# SPDX-License-Identifier: Apache-2.0
include $(TOPDIR)/rules.mk

NUCI_APP_ID:=olsr
NUCI_APP_TITLE:=NuCI app: OLSR mesh routing (olsrd)
NUCI_APP_DEPENDS:=+olsrd +olsrd-mod-jsoninfo +olsrd-mod-sgwdynspeed
PKG_VERSION:=0.6.0
PKG_RELEASE:=1

include ../nuci-app.mk

$(eval $(call BuildPackage,$(PKG_NAME)))
