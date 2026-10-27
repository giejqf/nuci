# SPDX-License-Identifier: Apache-2.0
#
# NuCI app: IP blocking (apps/nuci-app-banip).

include $(TOPDIR)/rules.mk

NUCI_APP_ID:=banip
NUCI_APP_TITLE:=NuCI app: IP blocking (banIP)
NUCI_APP_DEPENDS:=+banip
PKG_VERSION:=0.6.0
PKG_RELEASE:=1

include ../nuci-app.mk

$(eval $(call BuildPackage,$(PKG_NAME)))
