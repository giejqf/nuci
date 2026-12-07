# SPDX-License-Identifier: Apache-2.0
include $(TOPDIR)/rules.mk

NUCI_APP_ID:=tinyproxy
NUCI_APP_TITLE:=NuCI app: Tinyproxy HTTP Proxy
NUCI_APP_DEPENDS:=+tinyproxy
PKG_VERSION:=0.6.0
PKG_RELEASE:=1

include ../nuci-app.mk

$(eval $(call BuildPackage,$(PKG_NAME)))
